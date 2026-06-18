/**
 * Winston-based logger with console + file transports.
 */

import winston from 'winston';
import fs from 'fs';
import path from 'path';

const LOG_LEVEL = process.env.LOG_LEVEL || 'info';
const LOG_DIR = process.env.LOG_DIR || './logs';

let logger: winston.Logger;

export function initLogger(): winston.Logger {
  if (!fs.existsSync(LOG_DIR)) {
    fs.mkdirSync(LOG_DIR, { recursive: true });
  }

  const logFormat = winston.format.combine(
    winston.format.timestamp({ format: 'YYYY-MM-DD HH:mm:ss' }),
    winston.format.errors({ stack: true }),
    winston.format.printf(({ timestamp, level, message, ...meta }) => {
      const metaStr = Object.keys(meta).length ? ` ${JSON.stringify(meta)}` : '';
      return `[${timestamp}] [${level.toUpperCase()}] ${message}${metaStr}`;
    }),
  );

  const consoleFormat = winston.format.combine(
    winston.format.colorize(),
    winston.format.timestamp({ format: 'HH:mm:ss' }),
    winston.format.printf(({ timestamp, level, message }) => {
      return `[${timestamp}] [${level}] ${message}`;
    }),
  );

  logger = winston.createLogger({
    level: LOG_LEVEL,
    format: logFormat,
    transports: [
      new winston.transports.Console({ format: consoleFormat }),
      new winston.transports.File({
        filename: path.join(LOG_DIR, 'error.log'),
        level: 'error',
      }),
      new winston.transports.File({
        filename: path.join(LOG_DIR, 'combined.log'),
      }),
    ],
  });

  return logger;
}

export type Logger = winston.Logger;

export function getLogger(): Logger {
  if (!logger) {
    return initLogger();
  }
  return logger;
}

export function moduleLogger(moduleId: string): Logger {
  return getLogger().child({ module: moduleId });
}
