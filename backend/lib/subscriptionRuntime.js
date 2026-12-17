const store = require("../models/subscriptionStore");
const { createSubscriptionService } = require("./subscriptionService");

let service = createSubscriptionService(store);

function getSubscriptionService() {
  return service;
}

function setSubscriptionService(next) {
  service = next;
}

module.exports = { getSubscriptionService, setSubscriptionService };
