import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['src/tests/**/*.test.ts'],
    exclude: ['dist/**', 'node_modules/**'],
    // A TrpServer token in the developer's shell would switch every suite to
    // bearer auth and reach the plain-HTTP loopback servers several suites stand
    // up in place of the API origin. Tests that need one set a synthetic value.
    env: { TRANSKRIBUS_TRPSERVER_ACCESS_TOKEN: '' },
  },
});
