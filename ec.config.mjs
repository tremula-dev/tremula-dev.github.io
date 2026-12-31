import { tremulaAspenDark, tremulaAspenLight } from './src/themes/tremula-aspen.mjs';

const tremulaShellGrammar = {
  name: 'tremula-shell',
  scopeName: 'source.tremula-shell',
  patterns: [
    { include: '#prompt-line' },
    { include: '#output-values' },
  ],
  repository: {
    'prompt-line': {
      begin: '^(\\s*(?:tremula)?\\s*>)(?:\\s+)([a-zA-Z_][a-zA-Z0-9._-]*)',
      beginCaptures: {
        1: { name: 'punctuation.definition.prompt.shell' },
        2: { name: 'entity.name.function.shell' },
      },
      end: '$',
      patterns: [
        { name: 'string.quoted.single.shell', match: "'[^']*'" },
        { name: 'string.quoted.double.shell', match: '"(?:\\\\.|[^"\\\\])*"' },
        { name: 'constant.language.boolean.shell', match: '\\b(?:true|false|null|idle)\\b' },
        { name: 'constant.numeric.shell', match: '\\b-?\\d+(?:\\.\\d+)?\\b' },
        { name: 'keyword.operator.shell', match: '[\\[\\]\\{\\}\\(\\)\\?:=<>!,]+' },
        { name: 'variable.other.path.shell', match: '[A-Za-z_@][A-Za-z0-9_.-]*' },
      ],
    },
    'output-values': {
      patterns: [
        { name: 'string.quoted.double.json', match: '"(?:\\\\.|[^"\\\\])*"' },
        { name: 'constant.language.json', match: '\\b(?:true|false|null)\\b' },
        { name: 'constant.numeric.json', match: '\\b-?\\d+(?:\\.\\d+)?\\b' },
        { name: 'punctuation.separator.json', match: '[\\[\\]\\{\\},:]' },
      ],
    },
  },
};

export default {
  themes: [tremulaAspenDark, tremulaAspenLight],
  minSyntaxHighlightingColorContrast: 5.5,
  shiki: {
    langs: [tremulaShellGrammar],
  },
  styleOverrides: {
    // Deep pine surfaces in both dark (#0f1612) and light (#17231d) modes so bold
    // aspen/forest syntax colors stand out sharply against every page.
    codeBackground: ({ theme }) => (theme.type === 'dark' ? '#0f1612' : '#17231d'),
    codeForeground: '#f2f6ef',
    borderColor: ({ theme }) => (theme.type === 'dark' ? '#2a3a32' : '#26382f'),
    borderRadius: '0.2rem',
    borderWidth: '1px',
    codeFontFamily:
      "'JetBrains Mono Variable', 'JetBrains Mono', ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace",
    codeFontSize: '0.84rem',
    codeLineHeight: '1.6',
    uiFontFamily:
      "'Inter Variable', 'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif",
    frames: {
      editorTabBarBackground: ({ theme }) => (theme.type === 'dark' ? '#16201b' : '#203028'),
      editorActiveTabBackground: ({ resolveSetting }) => resolveSetting('codeBackground'),
      editorActiveTabForeground: '#f2f6ef',
      editorTabBarBorderBottomColor: '#2a3a32',
      terminalTitlebarBackground: ({ theme }) => (theme.type === 'dark' ? '#16201b' : '#203028'),
      terminalTitlebarForeground: '#c5d9ce',
      terminalTitlebarBorderBottomColor: '#2a3a32',
      terminalTitlebarDotsForeground: '#5b7a69',
      terminalBackground: ({ resolveSetting }) => resolveSetting('codeBackground'),
      inlineButtonForeground: '#cfe0d6',
      inlineButtonBackground: '#22332a',
      inlineButtonBorder: '#354d41',
      tooltipSuccessBackground: '#15803d',
      tooltipSuccessForeground: '#f2f6ef',
      shadowColor: 'transparent',
    },
  },
};
