// Versão do sistema (versionamento semântico, ver CHANGELOG.md na raiz do
// repositório). Vem do package.json, então é só mudar lá. Use apenas em
// componentes do servidor: assim o resto do package.json (a lista de
// bibliotecas e versões) não vai para o navegador.
import { version } from "../../package.json";

export const versao = version;
