class Theme < Doctopus::DefaultTheme
  map Doctopus::Markdown::CodeBlock, Code
  map Doctopus::Markdown::Heading, Heading
  map Doctopus::Markdown::Table, Table
end

# Code is on dark pine in light pages, too, as its colors are made for that.
class Code < Doctopus::Views::CodeBlock
  global_styles <<-CSS
    :root {
      --font: Inter, system-ui, sans-serif;
      --font-code: "JetBrains Mono", ui-monospace, Menlo, Consolas, monospace;
      --font-display: Newsreader, "Iowan Old Style", Palatino, Georgia, serif;
      --accent: light-dark(#266747, #75bd98);
      --accent-text: light-dark(#195c40, #94d4b1);
      --background: light-dark(#fcfbf6, #171d1a);
      --surface: light-dark(#eff1ea, #232c27);
      --text: light-dark(#38443c, #c6cbc3);
      --heading: light-dark(#192a22, #f4f2e9);
      --muted: light-dark(#59675e, #a2aca4);
      --line: light-dark(#d6dbd2, #39423c);
      --pine: light-dark(#17231d, #0f1612);
      --pine-raised: light-dark(#203028, #16201b);
      --pine-line: light-dark(#26382f, #2a3a32);
      --pine-text: #f2f6ef;
      --pine-muted: #a9c2b4;
      --code-background: var(--pine);
      --positive: light-dark(#266747, #75bd98);
      --warning: light-dark(#8a5a00, #fbbf24);
      --danger: light-dark(#a63a1e, #fb923c);
      --radius: 3px;
    }
    h1, h2, h3, h4 { color: var(--heading) }
    .hl-comment { color: #82a993 }
    .hl-keyword { color: #34d399; font-weight: 700 }
    .hl-function { color: #fbbf24; font-weight: 700 }
    .hl-string { color: #4ade80 }
    .hl-type { color: #38bdf8; font-weight: 700 }
    .hl-constant { color: #fb923c; font-weight: 700 }
    .hl-property, .hl-parameter { color: #99f6e4; font-style: normal }
    .hl-operator { color: #7dd3a8; font-weight: 700 }
    .hl-punctuation { color: #c7ddd0 }

    CSS

  styles do
    root "border-color: var(--pine-line); background: var(--pine); color: var(--pine-text)"
    title "border-color: var(--pine-line); background: var(--pine-raised); color: #c5d9ce"
    source "&:focus-visible { outline-color: #75bd98 }"
    copy "color: #cfe0d6; background: #22332a; border-color: #354d41; &:hover { color: #fff }"
  end
end

# Most tables have long texts, which need the space between lines and columns.
class Table < Doctopus::Views::Table
  styles do
    table <<-CSS
      & :is(th, td) { padding: 0.6rem 0.85rem }
      & th { background: var(--surface); color: var(--heading) }
      CSS
  end
end

class Heading < Doctopus::Views::Heading
  styles do
    root <<-CSS
      h1&, h2& { font-family: var(--font-display); font-weight: 500; letter-spacing: -0.025em }
      h1& { font-size: clamp(2.4rem, 4vw, 3.2rem); line-height: 1.08 }
      h2& { font-size: 1.95rem; line-height: 1.15 }
      CSS
  end
end
