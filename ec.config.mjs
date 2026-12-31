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
  themes: ['everforest-dark', 'everforest-light'],
  minSyntaxHighlightingColorContrast: 7,
  shiki: {
    langs: [tremulaShellGrammar],
  },
  styleOverrides: {
    // Deep forest dark / warm sage paper light with prominent ink foregrounds.
    codeBackground: ({ theme }) => (theme.type === 'dark' ? '#1c2420' : '#f0f2eb'),
    codeForeground: ({ theme }) => (theme.type === 'dark' ? '#ece5d3' : '#1d2b24'),
    borderColor: 'var(--sl-color-hairline)',
    borderRadius: '0.15rem',
    borderWidth: '1px',
    codeFontFamily:
      "'JetBrains Mono Variable', 'JetBrains Mono', ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace",
    codeFontSize: '0.84rem',
    codeLineHeight: '1.6',
    uiFontFamily:
      "'Inter Variable', 'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif",
    frames: {
      editorTabBarBackground: 'var(--sl-color-gray-7)',
      editorActiveTabBackground: ({ resolveSetting }) => resolveSetting('codeBackground'),
      terminalTitlebarBackground: 'var(--sl-color-gray-7)',
      terminalBackground: ({ resolveSetting }) => resolveSetting('codeBackground'),
      shadowColor: 'transparent',
    },
  },
};
