export interface BodyContactUsProps {
  InputInfo: {
    label: string;
    name: string;
    type?: "text" | "email" | "password" | "number" | "tel" | "search";
  };
}