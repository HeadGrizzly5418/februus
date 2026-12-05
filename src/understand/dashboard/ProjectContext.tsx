import { createContext, useContext } from "react";

const UnderstandProjectContext = createContext<string>("");

export function UnderstandProjectProvider({
  projectRoot,
  children,
}: {
  projectRoot: string;
  children: React.ReactNode;
}) {
  return (
    <UnderstandProjectContext.Provider value={projectRoot}>
      {children}
    </UnderstandProjectContext.Provider>
  );
}

export function useUnderstandProjectRoot(): string {
  return useContext(UnderstandProjectContext);
}
