# The website of Tremula. `crystal run site.cr -- serve` shows it while you write.
require "doctopus"
require "./src/*"

site = Doctopus::Site.new("Tremula", url: "https://tremula.dev",
  description: "In-memory, tree-structured distributed cache and key/value store with surgical path updates, " \
               "cascading expiry, rich data structures, and object-store durability.")
site.pages Doctopus.markdown("docs")
site.files "public"
site.theme = Theme.new
site.stylesheets << "/fonts/fonts.css"
site.logo = "/favicon.svg"
site.icon = "/favicon.svg"
site.repository = "https://github.com/tremula-dev"
site.edit_link "https://github.com/tremula-dev/tremula-dev.github.io/edit/main"
site.layout("docs") { DocsLayout.new }
site.layout("home") { HomeLayout.new }

site.menu "Guides", "/getting-started/introduction/", match: "/g"
site.menu "Commands", "/reference/commands/"
site.menu "Protocol", "/reference/protocol/"
site.menu "Crystal API", "/api/"

site.sidebar do
  section "Start here" do
    page "/getting-started/introduction"
    page "/getting-started/quickstart"
    page "/getting-started/first-app", "Build your first app"
  end
  section "Core concepts" do
    page "/guides/data-model"
    page "/guides/designing-your-tree"
    page "/guides/expiration-and-eviction"
    page "/guides/consistency-and-durability"
  end
  section "Working with data" do
    page "/guides/choosing-a-data-type"
    page "/guides/queries"
    page "/guides/specialized-structures"
    page "/guides/streams"
    page "/guides/transactions-and-versioning"
    page "/guides/leases"
    page "/guides/subscriptions"
    page "/guides/indexes"
  end
  section "Plugins" do
    page "/guides/gates", "Gates: validation and access"
    page "/guides/objects"
  end
  section "Clients and configuration" do
    page "/guides/clients"
    page "/guides/configuration"
  end
  section "Running Tremula" do
    page "/guides/clustering"
    page "/guides/operations"
  end
  section "Reference" do
    page "/reference/commands"
    page "/reference/protocol"
    page "/api/", "Crystal API"
  end
  section "Internals" do
    page "/internals/architecture"
  end
end

# Not at `/reference`, where `Commands` would be in the place of the command
# reference on disks which don't tell apart upper and lower case.
site.reference "/api", namespace: "Tremula", title: "Crystal API" do
  shard "tremula", "The Crystal client for one server or a cluster, and the protocol and routing that the server shares with it.", ref: "main"
end

# What is typed into `tremula shell`, and its answers.
site.grammar "tremula-shell", /(?mx)
  (?<operator>^(?:tremula)?>)
  | (?<function>(?<=>\s)[\w.-]+)
  | (?<boolean>^ERROR:)
  | (?<string>'[^']*'|"(?:\\.|[^"\\])*")
  | (?<constant>\b(?:true|false|null|nil|idle)\b|(?<![\w.$-])-?\d+(?:\.\d+)?\b(?![\w.-]))
  | (?<punctuation>[\[\]{}():,])/

# Runs the Crystal examples, each with a cluster from `bin/tremula`.
site.check_examples(files: "examples", before: <<-CRYSTAL)
  SERVER = #{Path["bin/tremula"].expand.to_s.inspect}
  require "./server"
  client = Tremula::Client.new
  cluster = Tremula::ClusterClient.new("127.0.0.1", 7420)
  Example.prepare(client, File.basename(Dir.current))
  CRYSTAL

site.run
