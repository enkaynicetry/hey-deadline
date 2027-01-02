// Đăng nhập bằng Cognito. Cùng tên hàm, tham số và kết quả như local/auth.js.
// Cần COGNITO_USER_POOL_ID và COGNITO_CLIENT_ID (output của stack hey-deadline-base).
// Đăng ký, xác nhận, đăng nhập là API công khai của Cognito nên Lambda không cần thêm quyền IAM.
const {
  CognitoIdentityProviderClient, SignUpCommand, ConfirmSignUpCommand, ResendConfirmationCodeCommand, InitiateAuthCommand,
  AdminCreateUserCommand, AdminSetUserPasswordCommand,
} = require('@aws-sdk/client-cognito-identity-provider');
const { CognitoJwtVerifier } = require('aws-jwt-verify');
const { fail } = require('../../errors');

const UserPoolId = process.env.COGNITO_USER_POOL_ID;
const ClientId = process.env.COGNITO_CLIENT_ID;
if (!UserPoolId || !ClientId) throw new Error('Thiếu biến môi trường COGNITO_USER_POOL_ID hoặc COGNITO_CLIENT_ID.');

const cognito = new CognitoIdentityProviderClient({ region: UserPoolId.split('_')[0] }); // ID có dạng ap-south-1_xxxx
// Kiểm tra chữ ký, thời hạn, user pool và client của token. Khóa công khai được tải một lần rồi giữ lại.
const verifier = CognitoJwtVerifier.create({ userPoolId: UserPoolId, clientId: ClientId, tokenUse: 'id' });

const attributes = ({ email, name }) => [{ Name: 'email', Value: email }, { Name: 'name', Value: name }];

const ERRORS = {
  UsernameExistsException: [409, 'Email này đã có tài khoản. Hãy đăng nhập.'],
  InvalidPasswordException: [400, 'Mật khẩu cần ít nhất 8 ký tự.'],
  NotAuthorizedException: [401, 'Email hoặc mật khẩu chưa đúng.'],
  UserNotFoundException: [401, 'Email hoặc mật khẩu chưa đúng.'],
  CodeMismatchException: [400, 'Mã xác nhận chưa đúng. Hãy kiểm tra lại email.'],
  ExpiredCodeException: [400, 'Mã xác nhận đã hết hạn. Hãy bấm Gửi lại mã.'],
  CodeDeliveryFailureException: [400, 'Không gửi được mã tới email này. Hãy kiểm tra lại địa chỉ.'],
  LimitExceededException: [429, 'Bạn đã thử quá nhiều lần. Hãy chờ ít phút rồi thử lại.'],
  TooManyRequestsException: [429, 'Bạn đã thử quá nhiều lần. Hãy chờ ít phút rồi thử lại.'],
  TooManyFailedAttemptsException: [429, 'Bạn đã thử quá nhiều lần. Hãy chờ ít phút rồi thử lại.'],
};
/** Gọi Cognito, đổi lỗi của AWS thành câu tiếng Việt. Lỗi lạ thì để nguyên cho app.js ghi log. */
const send = (command) => cognito.send(command).catch((e) => {
  throw ERRORS[e.name] ? Object.assign(fail(...ERRORS[e.name]), { code: e.name }) : e;
});

async function verifyToken(token) {
  const { sub, email, name } = await verifier.verify(token);
  return { id: sub, email, name };
}

module.exports = {
  async register({ email, password, name }) {
    const out = await send(new SignUpCommand({ ClientId, Username: email, Password: password, UserAttributes: attributes({ email, name }) }));
    return { user: { id: out.UserSub, email, name }, needsConfirm: !out.UserConfirmed };
  },

  async confirm({ email, code }) {
    try {
      await send(new ConfirmSignUpCommand({ ClientId, Username: email, ConfirmationCode: code }));
    } catch (e) {
      if (e.code !== 'NotAuthorizedException') throw e; // lỗi này nghĩa là tài khoản đã xác nhận từ trước
    }
    return { ok: true };
  },

  /** Đúng mật khẩu nhưng chưa xác nhận email: gửi lại mã và trả 403, giao diện sẽ mở màn hình nhập mã. */
  async login({ email, password }) {
    const out = await send(new InitiateAuthCommand({ ClientId, AuthFlow: 'USER_PASSWORD_AUTH', AuthParameters: { USERNAME: email, PASSWORD: password } })).catch(async (e) => {
      if (e.name !== 'UserNotConfirmedException') throw e;
      const sent = await send(new ResendConfirmationCodeCommand({ ClientId, Username: email })).then(() => true, (x) => {
        if (x.status === 429) return false; // xin mã quá nhiều lần: vẫn cho nhập mã đã nhận
        throw x;
      });
      throw fail(403, sent ? 'Tài khoản chưa xác nhận email. Mã mới đã được gửi.' : 'Chưa gửi thêm mã được. Hãy dùng mã trong email gần nhất hoặc chờ ít phút.');
    });
    const token = out.AuthenticationResult.IdToken;
    return { token, user: await verifyToken(token) };
  },

  /** Token hợp lệ thì trả user. Sai hoặc hết hạn thì ném lỗi, requireUser coi như chưa đăng nhập. */
  verifyToken,

  /** Chỉ dùng khi nạp dữ liệu mẫu: tạo tài khoản demo đã xác nhận, không gửi email. Cần quyền quản trị (CloudShell). */
  async createConfirmed({ email, password, name }) {
    const Username = email;
    await send(new AdminCreateUserCommand({ UserPoolId, Username, MessageAction: 'SUPPRESS', UserAttributes: [...attributes({ email, name }), { Name: 'email_verified', Value: 'true' }] }));
    await send(new AdminSetUserPasswordCommand({ UserPoolId, Username, Password: password, Permanent: true }));
    return module.exports.login({ email, password });
  },
};
