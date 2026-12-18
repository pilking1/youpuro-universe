export async function onRequestGet(context) {
  const privateKey = context.env.IMAGEKIT_PRIVATE_KEY;

  if (!privateKey) {
    return Response.json(
      { error: "ImageKit no está configurado" },
      { status: 500 }
    );
  }

  const url = new URL(context.request.url);

  const params = new URLSearchParams({
    limit: "100",
    skip: url.searchParams.get("skip") || "0"
  });

  const path = url.searchParams.get("path");

  if (path) {
    params.set("path", path);
  }

  const credentials = btoa(`${privateKey}:`);

  try {
    const response = await fetch(
      `https://api.imagekit.io/v1/files?${params}`,
      {
        headers: {
          Authorization: `Basic ${credentials}`
        }
      }
    );

    const data = await response.json();

    return Response.json(data, {
      status: response.status
    });

  } catch {
    return Response.json(
      { error: "Error al conectar con ImageKit" },
      { status: 502 }
    );
  }
}
