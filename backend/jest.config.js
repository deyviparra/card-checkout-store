/**
 * Nest 12 ships as ES modules, so Jest runs in its ESM mode
 * (see the `--experimental-vm-modules` flag in the npm scripts).
 * @type {import('jest').Config}
 */
export default {
  testEnvironment: 'node',
  roots: ['<rootDir>/src', '<rootDir>/test'],
  testRegex: '.*\\.(spec|e2e-spec)\\.ts$',
  extensionsToTreatAsEsm: ['.ts'],
  transform: { '^.+\\.ts$': '@swc/jest' },
  // Source files import siblings with a ".js" extension (ESM rule); map them back to the .ts file.
  moduleNameMapper: { '^(\\.{1,2}/.*)\\.js$': '$1' },
  collectCoverageFrom: [
    'src/**/*.ts',
    '!src/main.ts',
    // Command line entry point: reads argv and the environment, then calls tested functions.
    '!src/infrastructure/persistence/database-cli.ts',
    // Files that only declare types: they compile to nothing, so there is no code to cover.
    '!src/**/*.port.ts',
    '!src/domain/shared/domain-error.ts',
  ],
  // V8 measures the original TypeScript through source maps, so compiler-generated
  // decorator helpers are not counted as untested branches.
  coverageProvider: 'v8',
  coverageDirectory: 'coverage',
  coverageReporters: ['text', 'text-summary', 'lcov'],
  coverageThreshold: {
    global: { branches: 80, functions: 80, lines: 80, statements: 80 },
  },
};
