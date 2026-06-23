const baseUrl = process.env.RAPIDA_URL || `http://localhost:${process.env.PORT || 3000}`;
const response = await fetch(`${baseUrl}/api/health`);

if (!response.ok) {
  console.error(`Health check failed: HTTP ${response.status}`);
  process.exit(1);
}

const body = await response.json();
console.log(JSON.stringify({ baseUrl, ...body }, null, 2));
