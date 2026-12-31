import { easeCubicOut } from "d3-ease";
import { select } from "d3-selection";
import "d3-transition";
import { formatMoneyCents } from "./format.js";

export function prefersReducedMotion(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

/**
 * Animates the aerospace vector silhouette, telemetry flight arc, and ambient beacon with D3.js.
 */
export function animateJetStage(
  jetGroup: SVGGElement | null,
  arcPath: SVGPathElement | null,
  beaconCircle: SVGCircleElement | null,
): void {
  const reduced = prefersReducedMotion();

  if (jetGroup) {
    const node = select(jetGroup);
    node.interrupt();
    if (reduced) {
      node.attr("transform", "translate(0, 0)").style("opacity", "1").style("filter", "none");
    } else {
      node
        .attr("transform", "translate(-44, 6)")
        .style("opacity", "0")
        .style("filter", "blur(6px)")
        .transition()
        .duration(850)
        .ease(easeCubicOut)
        .attr("transform", "translate(0, 0)")
        .style("opacity", "1")
        .style("filter", "blur(0px)");
    }
  }

  if (arcPath) {
    const len = typeof arcPath.getTotalLength === "function" ? arcPath.getTotalLength() : 900;
    const node = select(arcPath);
    node.interrupt();
    if (reduced) {
      node.attr("stroke-dasharray", `${len}`).attr("stroke-dashoffset", "0").style("opacity", "0.85");
    } else {
      node
        .attr("stroke-dasharray", `${len}`)
        .attr("stroke-dashoffset", `${len}`)
        .style("opacity", "0.9")
        .transition()
        .duration(1100)
        .delay(140)
        .ease(easeCubicOut)
        .attr("stroke-dashoffset", "0");
    }
  }

  if (beaconCircle) {
    const node = select(beaconCircle);
    node.interrupt();
    if (reduced) {
      node.attr("r", "5").style("opacity", "0.9");
    } else {
      node
        .attr("r", "2")
        .style("opacity", "0.95")
        .transition()
        .duration(950)
        .delay(350)
        .ease(easeCubicOut)
        .attr("r", "14")
        .style("opacity", "0.18");
    }
  }
}

/**
 * Staggered frosted-glass blur-to-sharp entrance animation using D3.js transitions.
 */
export function animateGlassReveal(container: HTMLElement | null): void {
  if (!container) return;
  const targets = select(container).selectAll<HTMLElement, unknown>(".glass-reveal");
  targets.interrupt();

  if (prefersReducedMotion()) {
    targets.style("opacity", "1").style("transform", "none").style("filter", "none");
    return;
  }

  targets
    .style("opacity", "0")
    .style("transform", "translateY(10px)")
    .style("filter", "blur(6px)")
    .transition()
    .duration(520)
    .delay((_, i) => Math.min(i * 65, 260))
    .ease(easeCubicOut)
    .style("opacity", "1")
    .style("transform", "translateY(0px)")
    .style("filter", "blur(0px)")
    .on("end", function clearInlineTransform() {
      select(this).style("transform", null).style("filter", null);
    });
}

/**
 * Smooth D3.js tactile elevation pulse when an executive card is selected.
 */
export function pulseCardSelection(cardEl: HTMLElement | null): void {
  if (!cardEl || prefersReducedMotion()) return;
  const node = select(cardEl);
  node.interrupt();
  node
    .style("transform", "scale(0.992)")
    .transition()
    .duration(260)
    .ease(easeCubicOut)
    .style("transform", "scale(1)")
    .on("end", function clearScale() {
      select(this).style("transform", null);
    });
}

/**
 * Smooth D3.js whole-cent currency roll-up tween for executive KPI counters.
 */
export function animateMoneyCounter(el: HTMLElement | null, targetCents: number): void {
  if (!el) return;
  const node = select(el);
  node.interrupt();

  if (prefersReducedMotion()) {
    node.text(formatMoneyCents(targetCents));
    return;
  }

  const start = Math.round(targetCents * 0.45);
  node
    .text(formatMoneyCents(start))
    .transition()
    .duration(650)
    .ease(easeCubicOut)
    .tween("money", () => {
      return (t: number) => {
        const current = Math.round(start + (targetCents - start) * t);
        el.textContent = formatMoneyCents(current);
      };
    });
}

/**
 * Animates an SVG rect width smoothly with D3.js transitions.
 */
export function animateSvgBarWidth(
  rect: SVGRectElement | null,
  targetWidth: number,
  delayMs = 0,
): void {
  if (!rect) return;
  const clamped = Math.max(0, targetWidth);
  const node = select(rect);
  node.interrupt();

  if (prefersReducedMotion()) {
    node.attr("width", String(clamped));
    return;
  }

  node
    .attr("width", "0")
    .transition()
    .duration(780)
    .delay(delayMs)
    .ease(easeCubicOut)
    .attr("width", String(clamped));
}
