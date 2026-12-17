const crypto = require("crypto");

function passwordError(password) {
  const value = String(password || "");
  if (value.length < 10 || value.length > 72) return "Use a password between 10 and 72 characters.";
  return "";
}

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString("base64url");
  return new Promise((resolve, reject) => {
    crypto.scrypt(password, salt, 32, (error, hash) => {
      if (error) reject(error);
      else resolve(`${salt}.${hash.toString("base64url")}`);
    });
  });
}

function verifyPassword(password, stored) {
  const [salt, hash] = String(stored || "").split(".");
  if (!salt || !hash) return Promise.resolve(false);
  return new Promise((resolve, reject) => {
    crypto.scrypt(String(password || ""), salt, 32, (error, next) => {
      if (error) {
        reject(error);
        return;
      }
      const left = Buffer.from(hash, "base64url");
      if (left.length !== next.length) {
        resolve(false);
        return;
      }
      resolve(crypto.timingSafeEqual(left, next));
    });
  });
}

module.exports = { passwordError, hashPassword, verifyPassword };
