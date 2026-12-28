document.addEventListener("DOMContentLoaded", () => {
  console.log("TAHINI TOPUP BD loaded");

  const year = document.getElementById("year");
  if (year) year.textContent = new Date().getFullYear();
});
