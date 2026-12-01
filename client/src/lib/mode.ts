/** 'github' when built for GitHub Pages (data in a private GitHub repo), otherwise the Node server. */
export const IS_GITHUB = import.meta.env.VITE_BACKEND === 'github';
