module.exports = {
  preset: 'react-native',
  transformIgnorePatterns: ['node_modules/(?!((jest-)?react-native|@react-native(-community)?)/|react-native-markdown-display/|react-native-fit-image/)'],
  setupFiles: ['./jest.setup.js'],
};
