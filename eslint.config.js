import js from '@eslint/js'
import ts from 'typescript-eslint'
import globals from 'globals'
export default [
  {ignores:['node_modules','dist','data','coverage']},
  js.configs.recommended,
  ...ts.configs.recommended,
  { languageOptions:{globals:{...globals.node,...globals.browser}},rules:{'no-control-regex':'off'} }
]
