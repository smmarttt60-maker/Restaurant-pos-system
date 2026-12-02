import js from '@eslint/js';
import globals from 'globals';

const MODELS_ARE_PRIVATE = {
  group: ['**/db/models', '**/db/models/**', '**/db/tenantRepository.js', '**/db/platformRepository.js'],
  message:
    'Feature code must not use database models directly. Use createRepositories(restaurantId) from db/repositories.js (restaurant-owned data) so the restaurant ID can never be forgotten.',
};

export default [
  { ignores: ['node_modules/', 'coverage/'] },
  js.configs.recommended,
  {
    files: ['**/*.js'],
    languageOptions: {
      ecmaVersion: 'latest',
      sourceType: 'module',
      globals: { ...globals.node },
    },
    rules: {
      eqeqeq: ['error', 'always'],
      // Use the logger (never console) inside the app, so secrets can be redacted.
      'no-console': 'error',
      // Names starting with _ are deliberately unused (for example Express's `_next`).
      'no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }],
    },
  },
  // Feature code (modules, middleware, the app itself) may not reach for database models directly.
  {
    files: ['src/modules/**/*.js', 'src/middleware/**/*.js', 'src/app.js'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [MODELS_ARE_PRIVATE],
          paths: [
            {
              name: 'express',
              importNames: ['Router'],
              message: 'Create routes with createSecureRouter() so every route declares its permission.',
            },
          ],
        },
      ],
    },
  },
  // ...except the one file whose job is to build secure routers.
  {
    files: ['src/modules/auth/authorization.js'],
    rules: { 'no-restricted-imports': ['error', { patterns: [MODELS_ARE_PRIVATE] }] },
  },
];
