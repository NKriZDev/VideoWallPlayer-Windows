module.exports = {
  apps: [
    {
      name: "videowall-api",
      script: "dist/index.js",
      cwd: "/opt/videowall-api",
      env: {
        NODE_ENV: "production"
      }
    }
  ]
};
