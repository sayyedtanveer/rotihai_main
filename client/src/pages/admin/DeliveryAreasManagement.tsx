import React, { useState, useEffect } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { X, Plus, Save, ChevronDown, ChevronUp } from 'lucide-react';
import api from '@/lib/apiClient';
import { useQueryClient } from '@tanstack/react-query';
import { hybridPolicyError } from '@/lib/adminHybridDelivery';

interface DeliveryArea {
  id: string;
  name: string;
  pincodes: string[];
  latitude: number;
  longitude: number;
  isActive: boolean;
}

interface DeliveryAreasManagementProps {
  onClose?: () => void;
  onDirtyChange?: (dirty: boolean) => void;
  onSavedAndNext?: () => void;
}

function displayAreas(areas: DeliveryArea[]) {
  return areas.map(area => ({ ...area, pincodes: area.pincodes ?? [] }));
}

export const DeliveryAreasManagement: React.FC<DeliveryAreasManagementProps> = ({ onClose, onDirtyChange, onSavedAndNext }) => {
  const queries = useQueryClient();
  const [areas, setAreas] = useState<DeliveryArea[]>([]);
  const [savedAreas, setSavedAreas] = useState<DeliveryArea[]>([]);
  const [newAreaName, setNewAreaName] = useState('');
  const [newAreaPincodes, setNewAreaPincodes] = useState('');
  const [newAreaLat, setNewAreaLat] = useState('19.0728');
  const [newAreaLon, setNewAreaLon] = useState('72.8826');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [expandedArea, setExpandedArea] = useState<string | null>(null);
  const [editingPincodes, setEditingPincodes] = useState<Record<string, string>>({});
  const [showSettings, setShowSettings] = useState(false);
  const [defaultLat, setDefaultLat] = useState('19.0728');
  const [defaultLon, setDefaultLon] = useState('72.8826');
  const dirty = !!(newAreaName || newAreaPincodes || showSettings || Object.keys(editingPincodes).length ||
    JSON.stringify(areas) !== JSON.stringify(savedAreas));

  useEffect(() => {
    onDirtyChange?.(dirty || saving);
    return () => onDirtyChange?.(false);
  }, [dirty, saving, onDirtyChange]);

  // Fetch current delivery areas and default coordinates
  useEffect(() => {
    fetchAreas();
    fetchDefaultCoordinates();
  }, []);

  const fetchDefaultCoordinates = async () => {
    try {
      const response = await api.get('/api/admin/default-coordinates');
      if (response.data?.latitude && response.data?.longitude) {
        setDefaultLat(String(response.data.latitude));
        setDefaultLon(String(response.data.longitude));
        setNewAreaLat(String(response.data.latitude));
        setNewAreaLon(String(response.data.longitude));
      }
    } catch (err) {
      console.error('Error fetching default coordinates:', err);
      // Use fallback defaults
    }
  };

  const fetchAreas = async () => {
    try {
      setLoading(true);
      setError(null);
      const response = await api.get('/api/admin/delivery-areas');
      if (response.data?.areas) {
        const stored = displayAreas(response.data.areas);
        setAreas(stored);
        setSavedAreas(stored);
      }
    } catch (err) {
      setError('Failed to load delivery areas');
      console.error('Error fetching areas:', err);
    } finally {
      setLoading(false);
    }
  };

  const handleAddArea = () => {
    const trimmedName = newAreaName.trim();
    
    if (!trimmedName) {
      setError('Area name cannot be empty');
      return;
    }

    if (areas.some(a => a.name === trimmedName)) {
      setError('This area already exists');
      return;
    }

    const pincodes = newAreaPincodes
      .split(',')
      .map(p => p.trim())
      .filter(Boolean);
    if (!pincodes.length || pincodes.some(value => !/^\d{6}$/.test(value))) {
      setError('Enter at least one six-digit delivery pincode.');
      return;
    }

    // Validate and parse coordinates
    const lat = parseFloat(newAreaLat);
    const lon = parseFloat(newAreaLon);

    if (isNaN(lat) || isNaN(lon)) {
      setError('Coordinates must be valid numbers');
      return;
    }

    if (lat < -90 || lat > 90) {
      setError('Latitude must be between -90 and 90');
      return;
    }

    if (lon < -180 || lon > 180) {
      setError('Longitude must be between -180 and 180');
      return;
    }

    const newArea: DeliveryArea = {
      id: Date.now().toString(),
      name: trimmedName,
      pincodes,
      latitude: lat,
      longitude: lon,
      isActive: true,
    };

    setAreas([...areas, newArea]);
    setNewAreaName('');
    setNewAreaPincodes('');
    setNewAreaLat(defaultLat);
    setNewAreaLon(defaultLon);
    setError(null);
    setSuccess(`Added "${trimmedName}" with ${pincodes.length} pincodes and coordinates (${lat.toFixed(4)}, ${lon.toFixed(4)})`);
    setTimeout(() => setSuccess(null), 2000);
  };

  const handleRemoveArea = async (areaId: string) => {
    const area = areas.find(a => a.id === areaId);
    if (!area || saving) return;
    if (savedAreas.some(item => item.id === areaId)) {
      if (!window.confirm(`Remove ${area.name} from saved delivery coverage?`)) return;
      setSaving(true);
      try {
        await api.delete('/api/admin/delivery-areas/' + encodeURIComponent(areaId));
        setSavedAreas(previous => previous.filter(item => item.id !== areaId));
        void queries.invalidateQueries({ queryKey: ['/api/admin', 'delivery-settings'] });
      } catch (err) {
        setError(hybridPolicyError(err, 'Could not remove this delivery area.'));
        return;
      } finally {
        setSaving(false);
      }
    }
    setAreas(previous => previous.filter(item => item.id !== areaId));
    setError(null);
    setSuccess(`Removed "${area.name}"`);
  };

  const handleUpdatePincodes = (areaId: string, pincodesStr: string) => {
    const pincodes = pincodesStr
      .split(',')
      .map(p => p.trim())
      .filter(Boolean);
    if (pincodes.some(value => !/^\d{6}$/.test(value))) {
      setError('Use six-digit pincodes separated by commas.');
      return false;
    }

    setAreas(areas.map(a => 
      a.id === areaId ? { ...a, pincodes } : a
    ));
    setError(null);
    return true;
  };

  const handleUpdateDefaultCoordinates = async () => {
    try {
      const lat = parseFloat(defaultLat);
      const lon = parseFloat(defaultLon);

      if (!isFinite(lat) || !isFinite(lon)) {
        setError('Invalid coordinates');
        return;
      }

      await api.post('/api/admin/default-coordinates', { latitude: lat, longitude: lon });
      setSuccess('Default coordinates updated successfully!');
      setShowSettings(false);
      setTimeout(() => setSuccess(null), 2000);
    } catch (err: any) {
      setError(err.response?.data?.message || 'Failed to update default coordinates');
    }
  };

  const handleSaveAreas = async (next = false) => {
    try {
      const changed = areas.filter(area => !savedAreas.some(saved => saved.id === area.id && JSON.stringify(saved) === JSON.stringify(area)));
      if (!changed.length) {
        setError('Add or edit an area before saving.');
        return;
      }
      if (Object.keys(editingPincodes).length) {
        setError('Correct the highlighted pincodes before saving.');
        return;
      }

      setSaving(true);
      setError(null);

      const response = await api.put('/api/admin/delivery-areas', {
        areas: changed.map(a => ({
          id: a.id,
          name: a.name,
          pincodes: a.pincodes,
          latitude: a.latitude,
          longitude: a.longitude,
          isActive: a.isActive,
        })),
      });

      if (response.data?.areas) {
        const stored = displayAreas(response.data.areas);
        setAreas(stored);
        setSavedAreas(stored);
        await queries.invalidateQueries({ queryKey: ['/api/admin', 'delivery-settings'] });
        setSuccess('Delivery areas saved successfully!');
        setTimeout(() => setSuccess(null), 3000);
        if (next && stored.some(area => area.isActive && area.pincodes.some(pin => /^\d{6}$/.test(pin)))) {
          onSavedAndNext?.();
        }
      }
    } catch (err: any) {
      const errorMessage = err.response?.data?.message || 'Failed to save delivery areas';
      setError(errorMessage);
      console.error('Error saving areas:', err);
    } finally {
      setSaving(false);
    }
  };

  const handleKeyPress = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter') {
      handleAddArea();
    }
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center p-8">
        <div className="text-center">
          <div className="inline-block animate-spin rounded-full h-8 w-8 border-b-2 border-primary"></div>
          <p className="mt-2 text-muted-foreground">Loading delivery areas...</p>
        </div>
      </div>
    );
  }

  return (
    <div className="w-full max-w-3xl mx-auto">
      <Card>
        <CardHeader>
          <CardTitle>Delivery Areas & Pincodes Management</CardTitle>
          <CardDescription>
            Configure delivery areas and their service pincodes. Users can only order from configured pincodes.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-6">
          {/* Error Message */}
          {error && (
            <div className="bg-destructive/10 border border-destructive/50 text-destructive px-4 py-3 rounded-md">
              {error}
            </div>
          )}

          {/* Success Message */}
          {success && (
            <div className="bg-green-50 border border-green-200 text-green-800 px-4 py-3 rounded-md">
              {success}
            </div>
          )}

          {/* Default Coordinates Settings */}
          <div className="bg-blue-50 border border-blue-200 rounded-lg p-4 space-y-3">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="font-medium text-blue-900">📍 Default Coordinates</h3>
                <p className="text-xs text-blue-700 mt-1">Currently: {defaultLat}, {defaultLon}</p>
              </div>
              <Button
                onClick={() => setShowSettings(!showSettings)}
                variant="outline"
                size="sm"
              >
                {showSettings ? 'Cancel' : 'Edit'}
              </Button>
            </div>
            
            {showSettings && (
              <div className="space-y-2 pt-2 border-t border-blue-200">
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="text-xs font-medium text-blue-900">Latitude</label>
                    <Input
                      type="number"
                      step="0.0001"
                      value={defaultLat}
                      onChange={(e) => setDefaultLat(e.target.value)}
                      placeholder="19.0728"
                    />
                  </div>
                  <div>
                    <label className="text-xs font-medium text-blue-900">Longitude</label>
                    <Input
                      type="number"
                      step="0.0001"
                      value={defaultLon}
                      onChange={(e) => setDefaultLon(e.target.value)}
                      placeholder="72.8826"
                    />
                  </div>
                </div>
                <Button
                  onClick={handleUpdateDefaultCoordinates}
                  size="sm"
                  className="w-full"
                >
                  Save Default Coordinates
                </Button>
              </div>
            )}
          </div>

          {/* Add New Area Form */}
          <div className="border rounded-lg p-4 space-y-3">
            <h3 className="font-medium">➕ Add New Delivery Area</h3>
            <div className="space-y-3">
              <div>
                <label className="text-xs font-medium text-muted-foreground">Area Name</label>
                <Input
                  placeholder="e.g., Kurla West, Andheri, Dadar"
                  value={newAreaName}
                  onChange={(e) => setNewAreaName(e.target.value)}
                  onKeyPress={handleKeyPress}
                  className="mt-1"
                />
              </div>
              <div>
                <label className="text-xs font-medium text-muted-foreground">Pincodes</label>
                <Input
                  placeholder="comma-separated, e.g., 400070, 400086, 400025"
                  value={newAreaPincodes}
                  onChange={(e) => setNewAreaPincodes(e.target.value)}
                  onKeyPress={handleKeyPress}
                  className="mt-1"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-medium text-muted-foreground">Latitude</label>
                  <Input
                    type="number"
                    step="0.0001"
                    placeholder="19.0728"
                    value={newAreaLat}
                    onChange={(e) => setNewAreaLat(e.target.value)}
                    onKeyPress={handleKeyPress}
                    className="mt-1"
                  />
                </div>
                <div>
                  <label className="text-xs font-medium text-muted-foreground">Longitude</label>
                  <Input
                    type="number"
                    step="0.0001"
                    placeholder="72.8826"
                    value={newAreaLon}
                    onChange={(e) => setNewAreaLon(e.target.value)}
                    onKeyPress={handleKeyPress}
                    className="mt-1"
                  />
                </div>
              </div>
              <Button
                onClick={handleAddArea}
                className="w-full gap-2"
              >
                <Plus className="h-4 w-4" />
                Add Area with Coordinates
              </Button>
            </div>
            <p className="text-xs text-muted-foreground">
              Enter six-digit pincodes. The area coordinates are used for kitchen sorting and maps.
            </p>
          </div>

          {/* Current Areas List */}
          <div className="space-y-3">
            <label className="text-sm font-medium">
              Configured Areas ({areas.length})
            </label>
            
            {areas.length === 0 ? (
              <div className="text-center py-6 text-muted-foreground border border-dashed rounded-md">
                No delivery areas configured yet. Add one to get started.
              </div>
            ) : (
              <div className="space-y-2 max-h-96 overflow-y-auto">
                {areas.map((area) => (
                  <div key={area.id} className="border rounded-lg">
                    <div
                      className="flex items-center justify-between bg-secondary/50 p-3 hover:bg-secondary transition-colors cursor-pointer"
                      onClick={() => setExpandedArea(expandedArea === area.id ? null : area.id)}
                    >
                      <div className="flex-1">
                        <div className="font-medium">{area.name}</div>
                        <div className="text-xs text-muted-foreground">
                          {area.pincodes.length} pincodes configured
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        {expandedArea === area.id ? (
                          <ChevronUp className="h-4 w-4" />
                        ) : (
                          <ChevronDown className="h-4 w-4" />
                        )}
                        <button
                          disabled={saving}
                          onClick={(e) => {
                            e.stopPropagation();
                            void handleRemoveArea(area.id);
                          }}
                          className="text-destructive hover:text-destructive/80 transition-colors p-1"
                          title="Remove area"
                        >
                          <X className="h-4 w-4" />
                        </button>
                      </div>
                    </div>

                    {/* Expanded Area Details */}
                    {expandedArea === area.id && (
                      <div className="bg-white p-4 border-t space-y-4">
                        {/* Pincodes Edit */}
                        <div>
                          <label className="text-xs font-medium text-muted-foreground">
                            Edit Pincodes (comma-separated)
                          </label>
                          <Input
                            value={editingPincodes[area.id] ?? area.pincodes.join(', ')}
                            onChange={(e) => {
                              setEditingPincodes({
                                ...editingPincodes,
                                [area.id]: e.target.value
                              });
                            }}
                            onBlur={(e) => {
                              if (!handleUpdatePincodes(area.id, e.target.value)) return;
                              const newEditing = { ...editingPincodes };
                              delete newEditing[area.id];
                              setEditingPincodes(newEditing);
                            }}
                            placeholder="400070, 400086, 400025"
                            className="mt-1"
                          />
                          <p className="text-xs text-muted-foreground mt-1">
                            Current: {area.pincodes.length > 0 ? area.pincodes.join(', ') : 'None'}
                          </p>
                        </div>

                        {/* Coordinates Display */}
                        <div>
                          <label className="text-xs font-medium text-muted-foreground">
                            📍 Area Center Coordinates
                          </label>
                          <div className="grid grid-cols-2 gap-2 mt-1">
                            <div className="bg-gray-50 p-2 rounded border border-gray-200">
                              <p className="text-xs text-gray-600">Latitude</p>
                              <p className="text-sm font-medium text-gray-900">{area.latitude ? area.latitude.toFixed(4) : 'Not set'}</p>
                            </div>
                            <div className="bg-gray-50 p-2 rounded border border-gray-200">
                              <p className="text-xs text-gray-600">Longitude</p>
                              <p className="text-sm font-medium text-gray-900">{area.longitude ? area.longitude.toFixed(4) : 'Not set'}</p>
                            </div>
                          </div>
                          <p className="text-xs text-gray-500 mt-1">💡 Set during area creation. Click "Save Changes" to update.</p>
                        </div>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Info Box */}
          <div className="bg-blue-50 border border-blue-200 rounded-md p-3 text-sm text-blue-800">
            <p>
              <strong>📍 How it works:</strong> When users enter a pincode on home page, we check it against these configured pincodes first. This is faster and doesn't depend on map services.
            </p>
          </div>

          {/* Action Buttons */}
          <div className="flex gap-2 pt-4 border-t">
            <Button
              onClick={() => void handleSaveAreas()}
              disabled={saving || JSON.stringify(areas) === JSON.stringify(savedAreas)}
              className="flex-1 gap-2"
            >
              <Save className="h-4 w-4" />
              {saving ? 'Saving...' : 'Save Changes'}
            </Button>
            {onSavedAndNext && <Button onClick={() => void handleSaveAreas(true)}
              disabled={saving || JSON.stringify(areas) === JSON.stringify(savedAreas)}>Save and next</Button>}
            {onClose && (
              <Button
                onClick={onClose}
                variant="outline"
                className="flex-1"
              >
                Cancel
              </Button>
            )}
          </div>
        </CardContent>
      </Card>
    </div>
  );
};

export default DeliveryAreasManagement;
