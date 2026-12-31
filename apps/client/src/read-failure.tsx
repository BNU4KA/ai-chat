import { View } from 'react-native';
import { Button, ErrorNotice } from './ui';

type Query = { isError: boolean; isFetching: boolean; refetch: () => Promise<unknown> };

export function ReadFailure({ queries, message }: { queries: Query[]; message: string }) {
  const failed = queries.filter((query) => query.isError);
  if (!failed.length) return null;
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
      <View style={{ flex: 1 }}>
        <ErrorNotice error={message} />
      </View>
      <Button
        secondary
        disabled={failed.some((query) => query.isFetching)}
        onPress={() => {
          for (const query of failed) void query.refetch();
        }}
      >
        Try again
      </Button>
    </View>
  );
}
