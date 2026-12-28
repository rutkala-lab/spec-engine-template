/** The products whose line is drawn. The pictures lie on a branch of this repository, which `picture.yml` writes; nothing is written into a product. */
export const PRODUCTS = ['zohelo/zohelo-data'];

const HOME = 'rutkala-lab/spec-engine-template';
export const PAGE = `https://github.com/${HOME}/blob/picture/README.md`;
const fileOf = (product: string) => `${product.split('/')[1]}.svg`;

/** The picture for a text on GitHub. It shows the newest state whenever the page is opened, not the state when the text was written. */
export const pictureFor = (product: string): string[] => (PRODUCTS.includes(product)
  ? [`<a href="${PAGE}"><img alt="Where every issue stands on the assembly line" width="720" src="https://raw.githubusercontent.com/${HOME}/picture/${fileOf(product)}"></a>`, '', 'Reload the page for the newest state; it is drawn again every few minutes.', ''] : []);
export { fileOf };
