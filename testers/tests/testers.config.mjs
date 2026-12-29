// Settings of the small shop that the tests use.
export default {
  about: "It sells bread.",
  root: "tests/site",
  files: "tests/files",
  roles: [
    {
      id: "anna",
      who: "You are Anna, a cook.",
      knows: "paper lists",
      language: "en-GB",
      tasks: [{ text: "Buy bread", proof: async (page) => (await page.locator("#out").textContent()) === "bought" }, "Choose the dark kind"],
    },
    { id: "ben", who: "You are Ben, a student.", device: "phone", tasks: ["Buy bread"] },
  ],
};
