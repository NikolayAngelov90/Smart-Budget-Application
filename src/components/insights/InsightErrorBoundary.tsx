'use client';

import React, { Component, ReactNode } from 'react';
import { Box, Text, VStack, Button } from '@chakra-ui/react';
import { WarningIcon } from '@chakra-ui/icons';
import { useTranslations } from 'next-intl';

interface Props {
  children: ReactNode;
  fallback?: ReactNode;
}

interface State {
  hasError: boolean;
  error: Error | null;
}

/**
 * The default fallback. A function component, because the boundary is a class
 * and cannot call useTranslations itself.
 */
function InsightErrorFallback({ error, onReset }: { error: Error | null; onReset: () => void }) {
  const t = useTranslations('insights');
  return (
    <Box p={6} borderRadius="md" bg="danger.subtle" border="1px" borderColor="danger.fg">
      <VStack spacing={3} align="start">
        <Box display="flex" alignItems="center" gap={2}>
          <WarningIcon color="danger.fg" />
          <Text fontSize="sm" fontWeight="semibold" color="danger.fg">
            {t('detailsErrorTitle')}
          </Text>
        </Box>
        <Text fontSize="sm" color="danger.fg">
          {t('detailsErrorBody')}
        </Text>
        {error && process.env.NODE_ENV === 'development' && (
          <Text fontSize="xs" color="danger.fg" fontFamily="mono">
            {/* Development only: the raw message is for the developer. */}
            {/* eslint-disable-next-line no-restricted-syntax */}
            {error.message}
          </Text>
        )}
        <Button size="sm" colorScheme="red" variant="outline" onClick={onReset}>
          {t('detailsErrorRetry')}
        </Button>
      </VStack>
    </Box>
  );
}

/**
 * Error Boundary for Insight components
 * Catches rendering errors in metadata display and provides graceful fallback
 *
 * Story 6.4: Insight Metadata and Supporting Data
 * Addresses code review finding [MEDIUM-3]: Error boundary for metadata rendering failures
 */
export class InsightErrorBoundary extends Component<Props, State> {
  constructor(props: Props) {
    super(props);
    this.state = { hasError: false, error: null };
  }

  static getDerivedStateFromError(error: Error): State {
    // Update state so the next render will show the fallback UI
    return { hasError: true, error };
  }

  override componentDidCatch(error: Error, errorInfo: React.ErrorInfo) {
    // Log the error to console for debugging
    console.error('InsightErrorBoundary caught an error:', error, errorInfo);
  }

  handleReset = () => {
    this.setState({ hasError: false, error: null });
  };

  override render() {
    if (this.state.hasError) {
      // Custom fallback UI if provided
      if (this.props.fallback) {
        return this.props.fallback;
      }

      // Default fallback UI
      return <InsightErrorFallback error={this.state.error} onReset={this.handleReset} />;
    }

    return this.props.children;
  }
}
