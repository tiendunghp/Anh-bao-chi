import { StatusBar } from 'expo-status-bar';
import React from 'react';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { MainScreen } from './src/screens/MainScreen';
import { ThemeProvider, useAppTheme } from './src/theme/ThemeContext';

const AppContent: React.FC = () => {
  const { resolvedMode } = useAppTheme();
  return (
    <>
      <StatusBar style={resolvedMode === 'dark' ? 'light' : 'dark'} />
      <MainScreen />
    </>
  );
};

export default function App() {
  return (
    <SafeAreaProvider>
      <ThemeProvider>
        <AppContent />
      </ThemeProvider>
    </SafeAreaProvider>
  );
}
