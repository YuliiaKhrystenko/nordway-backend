import logo from "./assets/logo-nordway.svg";

export function Brand() {
  return (
    <span className="nw-wordmark">
      <img src={logo} alt="Nordway Premium Omega" />
      <small>CONTENT STUDIO</small>
    </span>
  );
}
