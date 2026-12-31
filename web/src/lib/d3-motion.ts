import { easeCubicOut } from "d3-ease";
import { select } from "d3-selection";
import "d3-transition";

export function prefersReducedMotion(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

/**
 * Animates the hero jet group onto the ramp using D3.js transitions, honoring prefers-reduced-motion.
 */
export function animateJetEntrance(jetGroup: SVGGElement | null): void {
  if (!jetGroup) return;
  const node = select(jetGroup);
  node.interrupt();

  if (prefersReducedMotion()) {
    node.attr("transform", "translate(0, 0)").style("opacity", "1");
    return;
  }

  node
    .attr("transform", "translate(-56, 0)")
    .style("opacity", "0.2")
    .transition()
    .duration(750)
    .ease(easeCubicOut)
    .attr("transform", "translate(0, 0)")
    .style("opacity", "1");
}
