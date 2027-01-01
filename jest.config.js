module.exports = {
  testEnvironment: "jsdom",
  testEnvironmentOptions: { url: "https://vibe-harness.test/" },
  setupFiles: ["<rootDir>/tests/support/env.js"],
  testMatch: ["<rootDir>/tests/**/*.test.js"],
  testTimeout: 20000
};
