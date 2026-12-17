function missingTable(error) {
  return Boolean(error && (error.code === "ER_NO_SUCH_TABLE" || Number(error.errno) === 1146));
}

async function rememberMissingTable(state, readMysql, onMemory) {
  if (state.tableMissing) return onMemory();
  try {
    return await readMysql();
  } catch (error) {
    if (!missingTable(error)) throw error;
    state.tableMissing = true;
    return onMemory();
  }
}

module.exports = { missingTable, rememberMissingTable };
