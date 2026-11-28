// Versão do sistema (versionamento semântico, ver CHANGELOG.md na raiz do
// repositório). Vem do package.json, então é só mudar lá. Só roda no
// servidor: assim o resto do package.json (a lista de bibliotecas e versões)
// não vai para o navegador. O "server-only" garante isso: se algum dia este
// arquivo for usado numa parte do código que roda no navegador, o build falha.
import "server-only";
import { version } from "../../package.json";

export const versao = version;
