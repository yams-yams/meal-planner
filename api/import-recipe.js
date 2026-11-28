const { fetchRecipePage } = require('../server/recipe-fetch.cjs');

module.exports = async function handler(request, response) {
  response.setHeader('Cache-Control', 'no-store');
  if (request.method !== 'POST') {
    response.setHeader('Allow', 'POST');
    return response.status(405).json({ error: 'Use POST to import a recipe URL.' });
  }

  const value = typeof request.body?.url === 'string' ? request.body.url : '';
  if (!value || value.length > 2_048) return response.status(400).json({ error: 'Enter a recipe URL no longer than 2,048 characters.' });

  try {
    const recipePage = await fetchRecipePage(value);
    return response.status(200).json(recipePage);
  } catch (error) {
    return response.status(error.statusCode ?? 502).json({ error: error.message || 'Could not fetch that recipe page.' });
  }
};
