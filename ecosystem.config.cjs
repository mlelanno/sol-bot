module.exports = {
  apps: [
    {
      name: 'trenchdesk',
      script: '/home/kilpi/sol-bot-dev/node_modules/.bin/tsx',
      args: 'server.ts',
      cwd: '/home/kilpi/sol-bot-dev',
      instances: 1,
      exec_mode: 'fork',
      autorestart: true,
      max_restarts: 10,
      min_uptime: '15s',
      max_memory_restart: '500M',
      out_file: '/home/kilpi/sol-bot-dev/logs/trenchdesk-out.log',
      error_file: '/home/kilpi/sol-bot-dev/logs/trenchdesk-error.log',
      log_date_format: 'YYYY-MM-DD HH:mm:ss Z',
      env: {
        NODE_ENV: 'production',
        PORT: '3000',
      },
    },
  ],
};
