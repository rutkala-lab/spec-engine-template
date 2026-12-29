// A program of the product.
const [word, code = "0"] = process.argv.slice(2);
if (word) console.log(`read ${word}`);
process.exit(Number(code));
