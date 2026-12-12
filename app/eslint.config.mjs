/* Lint for app/js/: catches names that are not defined, writes to imported bindings, unused variables, and reads of a
   module-level value before it is set. No packages besides ESLint itself:

     cd app && npx eslint@9 js

   The browser globals the app uses are listed here on purpose: a new global is a decision, not an accident.
   three.js is reached as window.THREE (vendor/ loads it as a plain script before the modules). */
const BROWSER = ['window', 'document', 'navigator', 'location', 'console', 'performance', 'localStorage', 'matchMedia',
  'setTimeout', 'clearTimeout', 'requestAnimationFrame', 'fetch', 'Blob', 'createImageBitmap', 'AbortController', 'ResizeObserver'];

export default [{
  files: ['js/**/*.js'],
  languageOptions: { ecmaVersion: 2022, sourceType: 'module', globals: Object.fromEntries(BROWSER.map(g => [g, 'readonly'])) },
  rules: {
    'no-undef': 'error', 'no-import-assign': 'error', 'no-redeclare': 'error', 'no-const-assign': 'error', 'no-dupe-keys': 'error',
    'no-unused-vars': ['error', { args: 'none', caughtErrors: 'none' }], 'no-unreachable': 'error', 'no-self-assign': 'error',
    // functions are hoisted; a module-level value read before its line runs would be a temporal-dead-zone error
    'no-use-before-define': ['error', { functions: false, classes: true, variables: false }],
  },
}];
