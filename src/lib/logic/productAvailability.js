export function isDistributionPaused(product) {
  return product?.distribution_paused === true || product?.not_for_sale === true;
}

export function normalizeProductAvailability(product) {
  return {
    ...product,
    distribution_paused: isDistributionPaused(product),
    not_for_sale: false,
  };
}
