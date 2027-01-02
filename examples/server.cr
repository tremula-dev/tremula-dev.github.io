# Comes before every example in the guides, see `site.cr`. It gives each of them
# a cluster of its own, in place of the one at ports 7420 to 7422 that they
# connect to.
require "tremula"

module Example
  # `SERVER` is the program to start, from `site.cr`.
  NODES = 3

  class_getter ports : Array(Int32) { start }
  # Each ends once the pipe to it is closed, which also happens if it's collected.
  @@nodes = [] of Process

  # The port of the node that the guides have at *port*.
  def self.port(port : Int32) : Int32
    port.in?(7420...7420 + NODES) ? ports[port - 7420] : port
  end

  # A plugin that comes with the server.
  def self.plugin(name : String) : Bytes
    File.read("#{File.dirname(SERVER)}/../lib/tremula-server/examples/objects/#{name}.wasm").to_slice
  end

  # What the guides have attached and stored by other means before their first
  # example. The name of an example is that of its folder.
  def self.prepare(client : Tremula::Client, example : String) : Nil
    case example
    when "gates-1"
      client.cluster_upgrade
      File.write("order_gate.wasm", plugin("order/order"))
    when "objects-1"
      client.cluster_upgrade
      client.plugin_attach("sales.*", "flash_sale", client.plugin_put(plugin("flash-sale/flash_sale")))
      client.set("sales.shoes", {"stock" => 5, "price" => 90})
    end
  end

  private def self.start : Array(Int32)
    # All are open at once, as a port could come up twice otherwise.
    free = Array.new(NODES) { TCPServer.new("127.0.0.1", 0) }
    ports = free.map(&.local_address.port)
    free.each(&.close)
    ports.each do |port|
      # `cat` ends along with this program, no matter how that ends.
      script = %("$0" "$@" </dev/null >server-#{port}.log 2>&1 & cat >/dev/null; kill -9 $!)
      @@nodes << Process.new("sh", ["-c", script, SERVER, "--port=#{port}", "--workers=2", "--store=file://#{Dir.current}/store", "--slots=64", "--shard-depth=sessions=2",
                                    "--no-journal"], input: Process::Redirect::Pipe)
    end
    deadline = Time.instant + 15.seconds
    ports.each { |port| wait(port, deadline) }
    ports
  end

  private def self.wait(port : Int32, deadline : Time::Instant) : Nil
    until ready?(port)
      raise "Tremula didn't start:\n#{Dir.glob("server-*.log").join('\n') { |file| File.read(file) }}" if Time.instant > deadline
      sleep 50.milliseconds
    end
  end

  private def self.ready?(port : Int32) : Bool
    client = Tremula::Client.new("127.0.0.1", port)
    client.cluster_topology["nodes"].as(Hash).size == NODES && client.set("ready", true) == true
  rescue IO::Error | Tremula::Error
    false
  ensure
    client.try &.close
  end
end

class Tremula::Client
  def self.new(host : String = "127.0.0.1", port : Int32 = DEFAULT_PORT, tls : Bool | OpenSSL::SSL::Context::Client = false,
               connect_timeout : Time::Span? = nil, tls_name : String? = nil)
    previous_def(host, Example.port(port), tls, connect_timeout, tls_name)
  end
end
