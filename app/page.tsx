import htmlSource from "../index.html?raw";
import scriptSource from "../script.js?raw";
import profileImage from "../Profile.png";

const bodyStart = htmlSource.indexOf("<body>") + "<body>".length;
const bodyEnd = htmlSource.lastIndexOf("</body>");
const profileSource = typeof profileImage === "string" ? profileImage : profileImage.src;
const bodyContent = htmlSource.slice(bodyStart, bodyEnd).replaceAll("Profile.png", profileSource);

export default function Home() {
  return (
    <>
      <div dangerouslySetInnerHTML={{ __html: bodyContent }} />
      <script dangerouslySetInnerHTML={{ __html: scriptSource }} />
    </>
  );
}
