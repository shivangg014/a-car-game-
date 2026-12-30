// What makes each car different: colours, plate, and for rivals a number, stripe and wing.

// car: 0 and 1 are the players, then the rivals in the order of CONFIG.rivals.drivers
export function carLook(car, { carModel, rivals }) {
  if (car < 2) {
    return { name: `P${car + 1}`, color: carModel.playerColors[car], seat: carModel.seatColors[car], plate: carModel.plates[car], wing: true };
  }
  const { name, number, color, stripe, rims, wing = true } = rivals.drivers[car - 2];
  return { name, number, color, stripe, rims, wing, seat: 0x232529, plate: name.toUpperCase(), rival: true };
}
