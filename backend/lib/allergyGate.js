let lookup = async () => false;

function setAllergyLookup(fn) {
  lookup = typeof fn === "function" ? fn : async () => false;
}

async function unresolvedAllergy(customerId, serviceDate) {
  return Boolean(await lookup(customerId, serviceDate));
}

module.exports = { setAllergyLookup, unresolvedAllergy };
