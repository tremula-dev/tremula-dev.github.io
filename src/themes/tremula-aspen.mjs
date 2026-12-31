// Custom bold aspen/forest syntax themes for Tremula docs.
// Both dark and light page modes use deep evergreen pine code surfaces
// (#0f1612 in dark mode, #17231d in light mode) so bold botanical colors
// pop with crisp contrast against both dark and warm-paper pages.

const boldAspenTokenSettings = [
  {
    settings: {
      foreground: '#f2f6ef',
    },
  },
  {
    scope: ['comment', 'punctuation.definition.comment'],
    settings: { foreground: '#82a993', fontStyle: 'italic' },
  },
  {
    scope: [
      'keyword',
      'keyword.control',
      'keyword.operator.new',
      'keyword.operator.expression',
      'keyword.operator.wordlike',
      'storage',
      'storage.type',
      'storage.modifier',
    ],
    settings: { foreground: '#34d399', fontStyle: 'bold' },
  },
  {
    scope: [
      'entity.name.function',
      'support.function',
      'meta.function-call entity.name.function',
      'variable.function',
      'entity.name.function.shell',
    ],
    settings: { foreground: '#fbbf24', fontStyle: 'bold' },
  },
  {
    scope: [
      'string',
      'string.quoted',
      'string.template',
      'punctuation.definition.string',
    ],
    settings: { foreground: '#4ade80' },
  },
  {
    scope: [
      'entity.name.type',
      'entity.name.class',
      'entity.name.struct',
      'entity.name.enum',
      'entity.name.interface',
      'entity.name.namespace',
      'entity.other.inherited-class',
      'support.type',
      'support.class',
    ],
    settings: { foreground: '#38bdf8', fontStyle: 'bold' },
  },
  {
    scope: [
      'constant.numeric',
      'constant.language',
      'constant.language.boolean',
      'constant.character',
      'constant.other',
      'support.constant',
    ],
    settings: { foreground: '#fb923c', fontStyle: 'bold' },
  },
  {
    scope: [
      'entity.name.tag',
      'meta.attribute',
      'entity.other.attribute-name',
      'constant.other.symbol',
      'entity.name.function.macro',
      'support.macro',
      'punctuation.definition.annotation',
      'meta.decorator',
      'storage.type.annotation',
    ],
    settings: { foreground: '#f472b6', fontStyle: 'bold' },
  },
  {
    scope: [
      'variable.parameter',
      'variable.other.property',
      'variable.other.member',
      'variable.other.object.property',
      'meta.object-literal.key',
      'support.type.property-name',
      'entity.name.tag.yaml',
    ],
    settings: { foreground: '#99f6e4' },
  },
  {
    scope: [
      'variable',
      'variable.other',
      'variable.other.path.shell',
      'identifier',
    ],
    settings: { foreground: '#f2f6ef' },
  },
  {
    scope: [
      'keyword.operator',
      'punctuation.separator',
      'punctuation.accessor',
      'punctuation.definition.prompt.shell',
    ],
    settings: { foreground: '#7dd3a8', fontStyle: 'bold' },
  },
  {
    scope: [
      'punctuation.bracket',
      'punctuation.section',
      'meta.brace',
    ],
    settings: { foreground: '#c7ddd0' },
  },
];

export const tremulaAspenDark = {
  name: 'tremula-aspen-dark',
  type: 'dark',
  colors: {
    'editor.background': '#0f1612',
    'editor.foreground': '#f2f6ef',
  },
  settings: boldAspenTokenSettings,
};

// Deep evergreen code blocks on the warm-paper light theme (`type: 'light'`
// binds to Starlight's `[data-theme='light']` selector).
export const tremulaAspenLight = {
  name: 'tremula-aspen-light',
  type: 'light',
  colors: {
    'editor.background': '#17231d',
    'editor.foreground': '#f2f6ef',
  },
  settings: boldAspenTokenSettings,
};
