const { getRobloxAvatarUrl } = require("../lib/roblox_avatar");

module.exports = async (req, res) => {
  if (req.method !== "GET") {
    return res.status(405).json({ error: "method_not_allowed" });
  }

  const id = String(req.query?.id || "");
  if (!/^\d+$/.test(id)) {
    return res.status(400).json({ error: "invalid_id" });
  }

  try {
    const avatarUrl = await getRobloxAvatarUrl(id);
    if (!avatarUrl) {
      res.setHeader("Cache-Control", "public, s-maxage=300");
      return res.status(404).json({ error: "avatar_not_found" });
    }

    const response = await fetch(avatarUrl);
    if (!response.ok) {
      console.error(`Roblox avatar image failed with status ${response.status}.`);
      return res.status(502).json({ error: "avatar_image_unavailable" });
    }

    const finalUrl = new URL(response.url || avatarUrl);
    if (
      finalUrl.protocol !== "https:" ||
      !(
        finalUrl.hostname === "rbxcdn.com" ||
        finalUrl.hostname.endsWith(".rbxcdn.com")
      )
    ) {
      console.error("Roblox avatar image redirected to an unexpected host.");
      return res.status(502).json({ error: "avatar_image_unavailable" });
    }

    const contentType = response.headers.get("content-type");
    if (!contentType?.startsWith("image/")) {
      console.error("Roblox avatar image response had an invalid content type.");
      return res.status(502).json({ error: "avatar_image_unavailable" });
    }

    const image = Buffer.from(await response.arrayBuffer());
    if (!image.length) {
      console.error("Roblox avatar image response was empty.");
      return res.status(502).json({ error: "avatar_image_unavailable" });
    }

    res.setHeader("Cache-Control", "public, s-maxage=300, stale-while-revalidate=600");
    res.setHeader("Content-Type", contentType);
    res.setHeader("X-Content-Type-Options", "nosniff");
    return res.status(200).send(image);
  } catch (error) {
    console.error("Roblox avatar image lookup failed.", error);
    return res.status(502).json({ error: "avatar_image_unavailable" });
  }
};
