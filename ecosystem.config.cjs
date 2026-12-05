module.exports = {
  apps: [
    {
      name: 'trenchdesk',
      script: 'npx',
      args: 'tsx server.ts',
      cwd: __dirname,
      instances: 1,
      exec_mode: 'fork',
      autorestart: true,
      max_restarts: 10,
      min_uptime: '15s',
      max_memory_restart: '900M',
      env: {
        NODE_ENV: 'production',
        PORT: '3000',
      },
    },
  ],
};
