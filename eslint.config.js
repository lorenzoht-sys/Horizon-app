import js from '@eslint/js'
import globals from 'globals'
import reactHooks from 'eslint-plugin-react-hooks'
import reactRefresh from 'eslint-plugin-react-refresh'
import tseslint from 'typescript-eslint'
import { defineConfig, globalIgnores } from 'eslint/config'

export default defineConfig([
  // .claude/worktrees : copies du dépôt que les agents créent pour travailler
  // isolés. Sans cette exclusion, le cliquet lint lancé depuis le checkout
  // principal comptait aussi les fichiers de chaque worktree et échouait à tort
  // (constaté le 2026-12-11, lot Q-06 de .claude/chantiers/BACKLOG.md) : 5 916
  // erreurs au lieu de 213, dont des erreurs d'analyse sur les fichiers du
  // checkout lui-même (typescript-eslint voit plusieurs tsconfigRootDir).
  globalIgnores(['dist', '.claude/worktrees']),
  {
    files: ['**/*.{ts,tsx}'],
    extends: [
      js.configs.recommended,
      tseslint.configs.recommended,
      reactHooks.configs.flat.recommended,
      reactRefresh.configs.vite,
    ],
    languageOptions: {
      globals: globals.browser,
    },
    rules: {
      // Espaces insécables : typographie française voulue (« … », « 14 h »), dans
      // les commentaires, le JSX, les gabarits et les expressions régulières.
      'no-irregular-whitespace': ['error', { skipComments: true, skipJSXText: true, skipTemplates: true, skipRegExps: true }],
      // Préfixe « _ » : paramètre imposé par une signature (mock, callback) ou
      // propriété écartée par déstructuration ({ cle: _cle, ...reste }).
      '@typescript-eslint/no-unused-vars': ['error', {
        argsIgnorePattern: '^_', varsIgnorePattern: '^_', caughtErrorsIgnorePattern: '^_', ignoreRestSiblings: true,
      }],
    },
  },
])
