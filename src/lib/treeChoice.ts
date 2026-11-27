import type { TreeVariant } from './tree';

// Which tree is shown. `?tree=a|b|c` overrides it for side-by-side comparison.
const fromUrl = new URLSearchParams(location.search).get('tree');
export const TREE_VARIANT: TreeVariant = fromUrl === 'a' || fromUrl === 'b' || fromUrl === 'c' ? fromUrl : 'b';
