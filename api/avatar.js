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
      res.setHeader("Cache-Control", "s-maxage=300");
      return res.status(200).json({ url: null });
    }

    res.setHeader("Cache-Control", "s-maxage=300");
    return res.status(200).json({ url: avatarUrl });
  } catch (error) {
    console.error("Roblox avatar lookup failed.", error);
    return res.status(502).json({ error: "avatar_lookup_failed", url: null });
  }
};
