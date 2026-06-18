#!/usr/bin/env python3
"""
Start the Discord bot as a fully detached daemon.
Survives the parent shell exiting.
"""
import os
import sys
import subprocess
from pathlib import Path

BOT_DIR = Path('/home/z/my-project/discord-bot')
LOG_FILE = BOT_DIR / 'logs' / 'bot.log'

# Double-fork daemonization
pid = os.fork()
if pid > 0:
    # Parent exits immediately
    print(f"Daemon started, parent exiting. Initial child PID: {pid}")
    sys.exit(0)

# Decouple from parent environment
os.setsid()

# Second fork
pid = os.fork()
if pid > 0:
    os._exit(0)

# Now we're the daemon child — redirect stdio to the log file
LOG_FILE.parent.mkdir(parents=True, exist_ok=True)
log_fd = os.open(str(LOG_FILE), os.O_WRONLY | os.O_CREAT | os.O_APPEND, 0o644)
os.dup2(log_fd, sys.stdout.fileno())
os.dup2(log_fd, sys.stderr.fileno())
os.dup2(os.open('/dev/null', os.O_RDONLY), sys.stdin.fileno())

# Start the bot
os.chdir(str(BOT_DIR))
env = os.environ.copy()
env['HOME'] = '/home/z/my-project'
os.execvpe('/usr/bin/node', ['/usr/bin/node', 'dist/bot/index.js'], env)
