# The name beside the logo is set in the display font.
module Brand
  BRAND = "gap: 0.45rem; font: 550 1.6rem/1 var(--font-display); letter-spacing: -0.035em; color: var(--heading)"
end

class DocsLayout < Doctopus::Layouts::Docs
  styles { brand Brand::BRAND }
end

class HomeLayout < Doctopus::Layouts::Plain
  CONTENTS = {
    "Start here and core concepts" => %w(getting-started/introduction getting-started/quickstart getting-started/first-app
      guides/data-model guides/designing-your-tree guides/expiration-and-eviction guides/consistency-and-durability),
    "Working with data" => %w(guides/choosing-a-data-type guides/queries guides/specialized-structures guides/streams
      guides/transactions-and-versioning guides/leases guides/subscriptions guides/indexes guides/gates guides/objects),
    "Clients, operations and reference" => %w(guides/clients guides/configuration guides/clustering guides/operations
      reference/commands reference/protocol internals/architecture),
  }

  styles do
    brand Brand::BRAND
    main <<-CSS
      max-width: 76rem; padding-top: 0;
      & h2 { margin: 0 0 1rem; font: 500 clamp(1.7rem, 3vw, 2.1rem)/1.12 var(--font-display); letter-spacing: -0.025em; text-wrap: balance }
      CSS
    opening <<-CSS
      display: grid; grid-template-columns: minmax(0, 1.25fr) minmax(0, 1fr); align-items: end; gap: 1rem 3rem; padding-top: clamp(2rem, 5vw, 3.5rem);
      @media (width < 52rem) { grid-template-columns: minmax(0, 1fr); position: relative }
      CSS
    words "padding-bottom: clamp(2.5rem, 6vw, 5rem)"
    name <<-CSS
      margin: 0; font: 480 clamp(4.4rem, 13vw, 9.5rem)/0.9 var(--font-display); letter-spacing: -0.055em; margin-left: -0.04em;
      CSS
    lead "max-width: 31em; margin: 1.75rem 0 0; font-size: clamp(1.1rem, 1.7vw, 1.3rem); line-height: 1.55; text-wrap: pretty"
    links "display: flex; flex-wrap: wrap; gap: 0.75rem 1.75rem; align-items: center; margin: 2rem 0 0; font-weight: 550"
    start <<-CSS
      padding: 0.6rem 1.15rem; border-radius: var(--radius); background: var(--accent); color: var(--background); text-decoration: none;
      &:hover { background: var(--accent-text) }
      CSS
    aspen <<-CSS
      color: var(--accent);
      @media (width < 52rem) { position: absolute; top: 1.5rem; right: 0; width: min(25vw, 8rem) }
      CSS
    ground "margin: 0; border: 0; border-top: 2px solid var(--accent)"
    part "padding-top: clamp(2.75rem, 6vw, 4.5rem)"
    intro "max-width: 44rem; margin: 0 0 1.75rem; text-wrap: pretty"
    fit <<-CSS
      display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 2rem 4rem;
      @media (width < 52rem) { grid-template-columns: minmax(0, 1fr) }
      & ul { margin: 0; padding: 0; list-style: none }
      & li { padding: 0.8rem 0; border-top: 1px solid var(--line); text-wrap: pretty }
      CSS
    contents <<-CSS
      display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 2.5rem 3rem;
      @media (width < 52rem) { grid-template-columns: minmax(0, 1fr) }
      & h2 { font-size: 1.45rem }
      & ul { margin: 0; padding: 0; list-style: none }
      & li { padding: 0.2rem 0 }
      CSS
  end

  def main_content
    opening
    session
    fit
    contents
  end

  private def opening : Nil
    div class: styles.opening do
      div class: styles.words do
        h1 "Tremula", class: styles.name
        p <<-TEXT, class: styles.lead
          An in-memory distributed cache and key/value store. Update individual paths in one shared tree, with cascading
          expiry, rich structures, and object-store durability.
          TEXT
        p class: styles.links do
          a "Quickstart", href: link_to("/getting-started/quickstart/"), class: styles.start
          a "What is Tremula?", href: link_to("/getting-started/introduction/")
          a "Command Reference", href: link_to("/reference/commands/")
        end
      end
      div(class: styles.aspen) { render Aspen.new }
    end
    hr class: styles.ground
  end

  private def session : Nil
    section class: styles.part do
      h2 "Every command has a path"
      p <<-TEXT, class: styles.intro
        A path leads to a single value, or to everything beneath it. Increment a counter without reading or rewriting the rest
        of the session. When the session expires, its children expire with it.
        TEXT
      render SessionDemo.new
    end
  end

  # From the introduction, which has the reasons.
  private def fit : Nil
    section class: [styles.part, styles.fit] do
      div do
        h2 "Made for"
        ul do
          li "Sessions, carts, and the state of users and tenants"
          li "Live feeds, leaderboards, rate limiters, and feature flags"
          li "Coordination, with leases, versions, and streams as work queues"
          li "Clusters that need no ZooKeeper or etcd, only an object store"
        end
      end
      div do
        h2 "Not made for"
        ul do
          li "Datasets much larger than the memory of the cluster"
          li "SQL joins, or transactions over several shards"
          li "Full-text search, or analytics over billions of old rows"
          li do
            text "Systems that need a proven database. Tremula is a prerelease and has not been in production yet, "
            a "see its status", href: link_to("/getting-started/introduction/#project-status--client-sdks")
          end
        end
      end
    end
  end

  private def contents : Nil
    nav class: [styles.part, styles.contents], aria: {label: "Documentation"} do
      CONTENTS.each do |title, paths|
        div do
          h2 title
          ul do
            paths.each do |path|
              page = site.page?("/#{path}/") || raise Doctopus::Error.new("The home page links to /#{path}/, which doesn't exist")
              li { a page.title, href: link_to(page.path) }
            end
            li { a "Crystal API", href: link_to("/api/") } if "reference/commands".in?(paths)
          end
        end
      end
    end
  end
end
