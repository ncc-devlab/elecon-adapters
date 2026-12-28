// Synthetic offline classifier: map the first weight to the notice label.
export async function noticeList(ctx) {
  const weights = await ctx.assets.readBytes("assets/weights.bin", { offset: 0, length: 1 });
  const labels = await ctx.assets.readJSON("assets/labels.json");
  return {
    items: [{ id: "welcome", title: labels[weights[0]], category: "academic", source: "Local example" }],
  };
}
