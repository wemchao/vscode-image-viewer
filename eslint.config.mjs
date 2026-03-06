import js from '@eslint/js';
import tsParser from '@typescript-eslint/parser';

export default [
	js.configs.recommended,
	{
		files: ['src/**/*.ts'],
		languageOptions: {
			parser: tsParser,
			parserOptions: {
				ecmaVersion: 'latest',
				sourceType: 'module',
			},
		},
		rules: {
			'curly': 'warn',
			'eqeqeq': 'warn',
			'semi': 'warn',
			'no-undef': 'off', // TypeScript handles this
			'no-unused-vars': 'off', // TypeScript handles this
		},
	},
	{
		ignores: ['out/**', 'dist/**', '**/*.d.ts', 'eslint.config.mjs'],
	},
];
