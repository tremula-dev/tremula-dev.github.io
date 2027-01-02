# The pen drawing of an aspen: every branch ends in two thinner ones. The seed
# makes it the same tree each time.
class Aspen < Doctopus::Component
  styles { root "display: block; width: 100%; height: auto; overflow: visible" }

  DEPTH = 9

  def view
    strokes = Array.new(DEPTH + 1) { String::Builder.new }
    @seed = 42_i64
    branch(strokes, 180.0, 310.0, -0.02, 65.0, DEPTH)
    tag "svg", class: styles.root, fill: "none", stroke: "currentColor", stroke_linecap: "round", aria: {hidden: true},
      attributes: {"viewBox" => "0 0 360 325"} do
      strokes.each_with_index { |path, depth| tag "path", d: path.to_s, stroke_width: (0.85 + depth ** 2 * 0.063).round(3) }
    end
  end

  @seed = 42_i64

  private def random : Float64
    @seed = @seed * 16_807 % 2_147_483_647
    @seed / 2_147_483_647
  end

  private def branch(strokes : Array(String::Builder), x : Float64, y : Float64, angle : Float64, length : Float64, depth : Int32) : Nil
    end_x, end_y = x + Math.sin(angle) * length, y - Math.cos(angle) * length
    strokes[depth] << 'M' << x.round(1) << ' ' << y.round(1) << 'L' << end_x.round(1) << ' ' << end_y.round(1)
    return if depth == 0
    {-1, 1}.each do |side|
      turn = angle * 0.86 + side * (0.18 + random * 0.59)
      branch(strokes, end_x, end_y, turn, length * (0.67 + random * 0.22), depth - 1)
    end
  end
end
