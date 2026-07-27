'use strict';

function taskPollDelayMs(attempt, hintedSeconds) {
  const backoff = [5000, 10000, 20000, 30000][Math.min(attempt, 3)];
  const serverMinimum = Math.max(0, Number(hintedSeconds) || 0) * 1000;
  return Math.max(backoff, serverMinimum);
}

module.exports = { taskPollDelayMs };
