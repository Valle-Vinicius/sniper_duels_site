const THUMBNAILS_API = "https://thumbnails.roblox.com/v1/users/avatar";

async function getRobloxAvatarUrl(id) {
  const response = await fetch(
    `${THUMBNAILS_API}?userIds=${encodeURIComponent(id)}&size=420x420&format=Png`
  );
  if (!response.ok) {
    throw new Error(`Roblox avatar lookup failed with status ${response.status}.`);
  }

  const payload = await response.json();
  const thumbnail = payload?.data?.[0];
  if (
    !thumbnail ||
    thumbnail.state !== "Completed" ||
    typeof thumbnail.imageUrl !== "string"
  ) {
    return null;
  }

  const avatarUrl = new URL(thumbnail.imageUrl);
  if (
    avatarUrl.protocol !== "https:" ||
    !(
      avatarUrl.hostname === "rbxcdn.com" ||
      avatarUrl.hostname.endsWith(".rbxcdn.com")
    )
  ) {
    throw new Error("Roblox avatar lookup returned an unexpected image host.");
  }

  return avatarUrl.href;
}

module.exports = { getRobloxAvatarUrl };
