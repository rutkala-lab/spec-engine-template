/** Every product keeps its own picture: its `picture.yml` puts it on the branch `picture` of its own repository. */
export const FILE = 'assembly-line.svg';
export const pageOf = (product: string): string => `https://github.com/${product}/blob/picture/README.md`;

/** The picture for a text on GitHub. It shows the newest state whenever the page is opened, not the state when the text was written. */
export const pictureFor = (product: string): string[] => [
  `<a href="${pageOf(product)}"><img alt="Where every issue stands on the assembly line" width="720" src="https://raw.githubusercontent.com/${product}/picture/${FILE}"></a>`, '', 'Reload the page for the newest state; it is drawn again every few minutes.', '',
];
