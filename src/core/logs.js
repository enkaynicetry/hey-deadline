const { spanOf } = require('./scheduler');

const REASONS = ['URGENT', 'UNDERESTIMATED', 'TIRED', 'FORGOT', 'OTHER'];

function makeLog({ userId, block, task, result, extra = {} }) {
  const plannedMin = spanOf(block).end - spanOf(block).start;
  return {
    id: block.id,
    userId,
    taskId: block.taskId,
    title: block.title,
    subject: task?.subject || '',
    priority: block.priority,
    date: block.date,
    startTime: block.startTime,
    endTime: block.endTime,
    deadline: task?.deadline || '',
    plannedMin,
    result,
    ...extra,
  };
}

module.exports = { REASONS, makeLog };