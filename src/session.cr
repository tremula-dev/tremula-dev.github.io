# A session in the tree, and commands which each concern another part of it.
# Choosing a command marks that part, without any JavaScript.
class SessionDemo < Doctopus::Component
  # A command, its answer, what it marks and what it means.
  record Command, id : String, input : String, output : String, note : String

  # The answers are those of `tremula shell`, in this order, after
  # `set sessions.s1 {"user":{"name":"Ada"},"views":0,"cart":[{"sku":"book-1","qty":1},{"sku":"pen-9","qty":3}]}`.
  COMMANDS = {
    Command.new("leaf", "incr sessions.s1.views", "1", "Changes one leaf. The rest of the session is neither read nor sent."),
    Command.new("match", "get sessions.s1.cart[?(@.qty > 1)].sku", %(["pen-9"]), "Filters on the server, and answers with the matching part only."),
    Command.new("branch", "expire sessions.s1 1800000 idle", "true", "Gives the whole branch 30 minutes. Each access to anything in it starts them again."),
  }

  styles do
    root <<-CSS
      display: grid; grid-template-columns: minmax(0, 1.25fr) minmax(0, 1fr); border: 1px solid var(--pine-line);
      border-radius: var(--radius); background: var(--pine); color: var(--pine-text);
      @media (width < 52rem) { grid-template-columns: minmax(0, 1fr) }
      CSS
    commands "margin: 0; padding: 0; border: 0; min-width: 0; display: flex; flex-direction: column"
    command <<-CSS
      flex: 1; display: block; position: relative; padding: 1.1rem 1.4rem 1.2rem; cursor: pointer; border-left: 3px solid transparent;
      &:not(:last-child) { border-bottom: 1px solid var(--pine-line) }
      &:hover { background: var(--pine-raised) }
      &:has(:checked) { background: var(--pine-raised); border-left-color: #fbbf24 }
      &:has(:focus-visible) { outline: 2px solid #fbbf24; outline-offset: -2px }
      CSS
    choice "position: absolute; opacity: 0; pointer-events: none"
    line "display: block; font: 0.875rem/1.7 var(--font-code); overflow-wrap: anywhere"
    note "display: block; margin-top: 0.45rem; font-size: 0.9rem; line-height: 1.5; color: var(--pine-muted)"
    tree <<-CSS
      padding: 1.4rem 1.6rem; border-left: 1px solid var(--pine-line); font: 0.875rem/1.9 var(--font-code); color: var(--pine-muted);
      @media (width < 52rem) { border-left: 0; border-top: 1px solid var(--pine-line) }
      & ul { margin: 0; padding: 0 0 0 1.35rem; list-style: none }
      & > ul { padding: 0 }
      & li { position: relative }
      & li li::before {
        content: ""; position: absolute; left: -0.9rem; top: 0; width: 0.65rem; height: 0.95em; border: solid #5b7a69;
        border-width: 0 0 1.5px 1.5px;
      }
      & li li:not(:last-child)::after { content: ""; position: absolute; left: -0.9rem; top: 0; bottom: 0; border-left: 1.5px solid #5b7a69 }
      CSS
    name <<-CSS
      padding: 0.1em 0.35em; margin-left: -0.35em; border-radius: 2px; transition: background 0.15s, color 0.15s;
      .SessionDemo-root:has([value="leaf"]:checked) &[data-in~="leaf"],
      .SessionDemo-root:has([value="match"]:checked) &[data-in~="match"],
      .SessionDemo-root:has([value="branch"]:checked) &[data-in~="branch"] { background: #fbbf24; color: #17231d }
      @media (prefers-reduced-motion: reduce) { transition: none }
      CSS
  end

  def view
    div class: styles.root do
      fieldset class: styles.commands, aria: {label: "Commands"} do
        COMMANDS.each_with_index { |command, index| command(command, index == 0) }
      end
      div(class: styles.tree, role: "group", aria: {label: "The tree"}) { tree }
    end
  end

  private def command(command : Command, checked : Bool) : Nil
    label class: styles.command do
      input type: "radio", name: "command", value: command.id, checked: checked, class: styles.choice
      shell "> #{command.input}"
      shell command.output
      span command.note, class: styles.note
    end
  end

  private def shell(line : String) : Nil
    code class: styles.line do
      site.highlighting.highlight(line, "tremula-shell") { |part, css| css ? span(part, class: css) : text(part) }
    end
  end

  private def tree : Nil
    ul do
      item "sessions" do
        item "s1", "branch" do
          item("user", "branch") { item "name: \"Ada\"", "branch" }
          item "views: 1", "branch leaf"
          item "cart", "branch" do
            item("0", "branch") { item "sku: \"book-1\"", "branch"; item "qty: 1", "branch" }
            item("1", "branch") { item "sku: \"pen-9\"", "branch match"; item "qty: 3", "branch" }
          end
        end
      end
    end
  end

  private def item(name : String, within : String? = nil) : Nil
    li { span name, class: styles.name, data: {in: within} }
  end

  private def item(name : String, within : String? = nil, &) : Nil
    li do
      span name, class: styles.name, data: {in: within}
      ul { yield }
    end
  end
end
