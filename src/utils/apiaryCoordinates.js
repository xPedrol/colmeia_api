const hasOwn = (object, property) =>
  Object.prototype.hasOwnProperty.call(object, property);

export function normalizeApiaryCoordinates(body = {}) {
  const hasLatitude = hasOwn(body, "latitude");
  const hasLongitude = hasOwn(body, "longitude");

  if (!hasLatitude && !hasLongitude) {
    return { provided: false, latitude: null, longitude: null };
  }

  if (hasLatitude !== hasLongitude) {
    return { error: "Latitude e longitude devem ser informadas juntas." };
  }

  const { latitude, longitude } = body;
  if (latitude === null && longitude === null) {
    return { provided: true, latitude: null, longitude: null };
  }

  if (latitude === null || longitude === null) {
    return { error: "Latitude e longitude devem ser informadas juntas." };
  }

  if (
    typeof latitude !== "number" ||
    typeof longitude !== "number" ||
    !Number.isFinite(latitude) ||
    !Number.isFinite(longitude)
  ) {
    return { error: "Latitude e longitude devem ser números válidos." };
  }

  if (latitude < -90 || latitude > 90) {
    return { error: "Latitude deve estar entre -90 e 90." };
  }

  if (longitude < -180 || longitude > 180) {
    return { error: "Longitude deve estar entre -180 e 180." };
  }

  return { provided: true, latitude, longitude };
}
