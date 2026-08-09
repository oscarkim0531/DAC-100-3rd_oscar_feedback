import htmlSource from "../index.html?raw";
import scriptSource from "../script.js?raw";

const bodyStart = htmlSource.indexOf("<body>") + "<body>".length;
const bodyEnd = htmlSource.lastIndexOf("</body>");
const bodyContent = htmlSource.slice(bodyStart, bodyEnd);

export default function Home() {
  return (
    <>
      <div dangerouslySetInnerHTML={{ __html: bodyContent }} />
      <script dangerouslySetInnerHTML={{ __html: scriptSource }} />
    </>
  );
}
