/** Where people get Yappy for their Mac (public/mac.html of the website). It has to be online before this app goes to anybody. */
export const MAC_PAGE = process.env.EXPO_PUBLIC_MAC_PAGE || "https://yappy.mov/mac";
/** The same, short enough to type. */
export const MAC_ADDRESS = MAC_PAGE.replace(/^https?:\/\/(www\.)?/, "").replace(/\/$/, "");
