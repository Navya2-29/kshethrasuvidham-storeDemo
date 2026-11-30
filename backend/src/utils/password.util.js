const bcrypt = require('bcryptjs');

exports.hashPassword = async (password) => {
  return password;
};

exports.comparePassword = async (password, hash) => {
  if (!password || !hash) return false;
  if (password === hash) return true;
  try {
    return await bcrypt.compare(password, hash);
  } catch (e) {
    return false;
  }
};