import obsidianmd from 'eslint-plugin-obsidianmd';
import tsparser from '@typescript-eslint/parser';
import tseslint from 'typescript-eslint';
import prettier from 'eslint-plugin-prettier';
import eslintConfigPrettier from 'eslint-config-prettier';

export default [
  {
    ignores: [
      'node_modules/**',
      'main.js',
      'manifest.json',
      'versions.json',
      'scripts/**',
      'demos/**',
      '.*/**',
      'examples/**',
      'docs/**',
      'dist/**',
      'tests/integration/**',
      '**/*.js',
      '**/*.mjs',
      '**/*.cjs',
    ],
  },
  ...obsidianmd.configs.recommended,
  {
    rules: {
      'obsidianmd/no-plugin-as-component': 'off',
      'obsidianmd/no-view-references-in-plugin': 'off',
      'obsidianmd/no-unsupported-api': 'off',
      'obsidianmd/prefer-file-manager-trash-file': 'off',
      // Off on purpose: all DOM/Node checks must use native `instanceof` — the
      // plugin rule only understands the deprecated wrapper. Native
      // `instanceof` is cross-window only for Node/UIEvent derivatives
      // (Obsidian 1.16), so the classes that still are not are banned below.
      'obsidianmd/prefer-instanceof': 'off',
    },
  },
  {
    files: ['src/utils/patterns.ts'],
    rules: {
      'obsidianmd/regex-lookbehind': 'off',
    },
  },
  {
    files: ['src/**/*.ts'],
    languageOptions: {
      parser: tsparser,
      parserOptions: {
        sourceType: 'module',
        project: ['./tsconfig.json'],
      },
    },
    plugins: {
      prettier: prettier,
    },
    rules: {
      'no-unused-vars': 'off',
      'no-empty': 'off',
      '@typescript-eslint/no-unused-vars': ['error', { args: 'none' }],
      '@typescript-eslint/ban-ts-comment': 'off',
      'no-prototype-builtins': 'off',
      '@typescript-eslint/no-empty-function': 'off',
      '@typescript-eslint/no-explicit-any': 'warn',
      '@typescript-eslint/no-unsafe-assignment': 'warn',
      'no-useless-assignment': 'off',
      'preserve-caught-error': 'off',
      'obsidianmd/no-plugin-as-component': 'error',
      'obsidianmd/no-view-references-in-plugin': 'error',
      'obsidianmd/no-unsupported-api': 'error',
      'obsidianmd/prefer-create-el': 'warn',
      'obsidianmd/prefer-file-manager-trash-file': 'warn',
      'obsidianmd/ui/sentence-case': [
        'error',
        {
          // DESCRIPTION: is a case-sensitive syntax token the parser matches
          // exactly; it is echoed into the UI verbatim, not prose.
          ignoreRegex: ['^DESCRIPTION:$'],
        },
      ],
      // New code must use native `instanceof`, never the deprecated
      // Node.instanceOf() helper — and never native `instanceof` for the
      // classes that only match within one window.
      'no-restricted-syntax': [
        'error',
        {
          selector: "MemberExpression[property.name='instanceOf']",
          message:
            'Use native `instanceof`; Node.instanceOf() is deprecated since 1.16.',
        },
        {
          selector:
            "BinaryExpression[operator='instanceof'][right.name=/^(File|Blob|DOMRect|URL)$/]",
          message:
            'Native `instanceof` does not match File, Blob, DOMRect or URL across windows (Obsidian 1.16). Use that object’s own window constructor, e.g. `doc.defaultView!.File`, or a duck-typed check.',
        },
      ],
    },
  },
  {
    files: ['tests/**/*.ts', '__mocks__/**/*.ts'],
    ...tseslint.configs.disableTypeChecked,
    languageOptions: {
      ...tseslint.configs.disableTypeChecked.languageOptions,
      parser: tsparser,
      globals: {
        describe: 'readonly',
        it: 'readonly',
        test: 'readonly',
        expect: 'readonly',
        jest: 'readonly',
        beforeEach: 'readonly',
        afterEach: 'readonly',
        beforeAll: 'readonly',
        afterAll: 'readonly',
        global: 'writable',
        parser: 'writable',
      },
    },
    rules: {
      ...tseslint.configs.disableTypeChecked.rules,
      '@typescript-eslint/no-unsafe-assignment': 'off',
      '@typescript-eslint/no-explicit-any': 'off',
      'no-unused-vars': 'off',
      'no-undef': 'off',
      '@typescript-eslint/no-unused-vars': 'off',
      'no-empty': 'off',
      'import/no-nodejs-modules': 'off',
      'obsidianmd/no-nodejs-modules': 'off',
      'obsidianmd/prefer-create-el': 'off',
      'obsidianmd/no-global-this': 'off',
      'obsidianmd/prefer-active-doc': 'off',
      'obsidianmd/prefer-window-timers': 'off',
      'obsidianmd/no-misused-promises': 'off',
      'obsidianmd/ui/sentence-case': 'off',
    },
  },
  eslintConfigPrettier,
];
